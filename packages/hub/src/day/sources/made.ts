/**
 * What was made for a person in their day: their journal as it was
 * written, each delivery of the jobs that run for them or for a space they
 * are an admin of (VAN-5071), and each showcase made of an item they own. Each is a place to go back to, so Today draws it as a mark
 * that opens it. A journal written turn after turn reads as one mark an
 * hour, with how many times it was written. Read from the hub's own rows, so
 * Today draws it before the person's tools answer. A job's page a person
 * expected, by the clock or by their own press, that did not come says so
 * with why, and the next ones still to come today say when.
 */
import type { Activity, DaySource } from '../activity.ts';
import { journalHref } from '../../web/journal-days.ts';
import { showcaseHref } from '../../tracking/showcase-rules.ts';
import { itemHref } from '../../web/item-href.ts';
import { deliveryHref, deliveryMark, madeBetween, type Delivery } from '../../desk/delivery.ts';
import type { DeskRun } from '../../desk/acts.ts';
import { runHref } from '../../floor/words.ts';
import { dueBetween, type DueJob } from '../../jobs/due.ts';

/** The most of each kind one day reads. */
const MADE = 200;
/** The most jobs still to come that a day names. */
const DUE = 3;

/** One page of a journal as one hour wrote it: how many times, the last time, and by whom. */
export interface Written {
  /** The hour it was written in, as an instant. */
  readonly hour: Date;
  readonly at: Date;
  /** The day the page is of. */
  readonly day: string;
  readonly slug: string;
  readonly agent: string | null;
  readonly times: number;
}

/** A page's day as a person reads it in a title: Jul 21. */
const dayWord = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/**
 * The journal's writing as one mark for each hour that held some, at its last time in the hour, with how many times it
 * was written, whatever pages it wrote. An hour that wrote pages of other days than `day`, such as a job filling in
 * older ones, says so and holds a link to each.
 */
export function journalMarks(written: readonly Written[], day: string): Activity[] {
  const hours = new Map<number, Written[]>();
  for (const w of written) hours.set(w.hour.getTime(), [...(hours.get(w.hour.getTime()) ?? []), w]);
  return [...hours]
    .sort(([a], [b]) => a - b)
    .map(([hour, pages]): Activity => {
      const last = pages.reduce((x, y) => (y.at > x.at ? y : x));
      const own = pages.find((w) => w.day === day);
      const opens = own ?? last;
      const times = pages.reduce((n, w) => n + w.times, 0);
      const often = times === 1 ? 'written' : `written ${times} times`;
      const others = pages.length - (own ? 1 : 0);
      const title = pages.length === 1 ? `${own ? 'Your journal' : `Your journal for ${dayWord(opens.day)}`}, ${often}` : own ? `Your journal and ${others === 1 ? '1 other day' : `${others} other days`} of it, ${often}` : `${others} other days of your journal, ${often}`;
      const link = (w: Written): string => journalHref(w.slug, { day: w.day });
      return {
        id: `journal:${hour}`,
        kind: 'made',
        made: 'journal',
        at: last.at.toISOString(),
        title,
        who: [],
        by: last.agent ?? 'you',
        href: link(opens),
        times,
        group: 'journal',
        ...(pages.length > 1 ? { pages: [...pages].sort((a, b) => b.day.localeCompare(a.day)).map((w) => ({ title: w.day === day ? 'Today' : dayWord(w.day), href: link(w), times: w.times })) } : {}),
      };
    });
}

/** A job by its name, and the space it is for. */
const jobName = (r: { readonly template: string; readonly space: string | null }): string => (r.space ? `${r.template} for ${r.space}` : r.template);

/** What a job delivered as a mark: a page a space's job wrote says which space it is for, since every space's briefing has one name. */
function deliveryActivity(d: Delivery): Activity {
  const m = deliveryMark(d);
  const job = jobName(d);
  const page = !!d.space && d.things.length === 1 && d.things[0]!.kind === 'page' && !!d.things[0]!.href;
  // A mark that names no one thing says which job made what it lists.
  const title = page ? `${d.space}: ${m.title}` : m.href === deliveryHref(d.run) ? `${job} ${m.title}` : m.title;
  return { id: `delivery:${d.run}`, kind: 'made', made: 'delivery', at: d.at.toISOString(), title, href: m.href, who: [], by: page ? d.template : job, group: groupOf(d), ...(d.hand ? { hand: true } : {}), ...(d.fresh ? { unread: true } : {}) };
}

/** What every version of one job's page shares: the job, and the space it is for. */
const groupOf = (r: { readonly template: string; readonly space: string | null }): string => `${r.template}/${r.space ?? ''}`;

/** A job's page that was due and did not come, with why. */
const missedActivity = (r: DeskRun): Activity => ({ id: `missed:${r.run}`, kind: 'made', made: 'delivery', at: r.at.toISOString(), title: jobName(r), href: runHref(r.run), who: [], by: r.template, group: groupOf(r), ...(r.hand ? { hand: true } : {}), missed: r.why ?? 'It stopped before it made anything.' });

/** A job still to come today. */
const dueActivity = (d: DueJob): Activity => ({ id: `due:${d.install}`, kind: 'made', made: 'delivery', at: d.at.toISOString(), title: jobName(d), who: [], by: d.template, group: groupOf(d), due: true });

export const madeSource: DaySource = {
  name: 'made',
  live: false,
  kinds: ['made'],
  async read(ctx, p, w) {
    const now = new Date();
    const [journal, { delivered, missed }, showcases, due] = await Promise.all([
      ctx.dbRead.query<Written>(
        `select date_trunc('hour', v.created_at) as hour, max(v.created_at) as at, v.day, ws.slug, (array_agg(v.agent order by v.created_at desc))[1] as agent, count(*)::int as times
           from journal_versions v join workspaces ws on ws.id = v.workspace_id
          where ws.org_id = $1 and ws.kind = 'personal' and ws.owner_user_id = $2 and v.created_at >= $3 and v.created_at < $4 and v.rollback_of is null
          group by 1, v.day, ws.slug order by 1, 2 limit $5`,
        [p.orgId, p.userId, w.start, w.end, MADE],
      ),
      madeBetween(ctx, p, w.start, w.end, MADE),
      // Read by item (VAN-3122): the person's own items touched since the day began that hold a showcase (item_rows_owned_showcase), then each one's showcase in it.
      ctx.dbRead.query<{ id: string; key: string; title: string; slug: string; at: Date; file: string; sentence: string; by: string }>(
        `select e.id, i.key, i.title, ws.slug, e.at, e.data ->> 'fileId' as file, e.data ->> 'sentence' as sentence, e.data ->> 'by' as by
           from items i
           join workspaces ws on ws.id = i.workspace_id and ws.disabled_at is null
           join lateral (select x.id, x.at, x.data from item_events x where x.item_id = i.id and x.type = 'showcased' and x.data ->> 'verdict' = 'made' and x.at >= $2 and x.at < $3 order by x.position limit 10) e on true
          where i.org_id = $1 and i.updated_at >= $2 and i.owner_kind = 'user' and i.owner_id = $4 and i.showcase is not null
          order by e.at limit $5`,
        [p.orgId, w.start, w.end, p.userId, MADE],
      ),
      now >= w.start && now < w.end ? dueBetween(ctx.dbRead, p.orgId, p.userId, now, w.end) : [],
    ]);
    return {
      activity: [
        ...journalMarks(journal, w.day),
        ...delivered.map(deliveryActivity),
        ...missed.map(missedActivity),
        ...due.slice(0, DUE).map(dueActivity),
        ...showcases.map((r): Activity => ({ id: `showcase:${r.id}`, kind: 'made', made: 'showcase', group: `showcase:${r.key}`, ...(r.by === 'job' ? {} : { hand: true }), at: r.at.toISOString(), title: r.sentence || r.title, who: [], key: r.key, by: r.by === 'job' ? 'the showcase job' : 'you', href: r.file ? showcaseHref(r.key, r.file) : itemHref(r.slug, r.key) })),
      ],
    };
  },
};
