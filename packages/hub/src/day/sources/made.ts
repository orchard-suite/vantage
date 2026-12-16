/**
 * What was made for a person in their day: their journal as it was
 * written, each report their jobs handed in, and each showcase made of an
 * item they own. Each is a place to go back to, so Today draws it as a mark
 * that opens it. A journal written turn after turn reads as one mark per
 * stretch of writing, at its last version. Read from the hub's own rows, so
 * Today draws it before the person's tools answer.
 */
import type { Activity, DaySource } from '../activity.ts';
import { journalHref } from '../../web/journal-days.ts';
import { showcaseHref } from '../../tracking/showcase-rules.ts';
import { itemHref } from '../../web/item-href.ts';

/** The most of each kind one day reads. */
const MADE = 200;
/** Versions of the journal within this many minutes of the last one are one stretch of writing. */
export const JOURNAL_GAP_MIN = 60;

interface Version {
  readonly id: string;
  readonly at: Date;
  readonly day: string;
  readonly slug: string;
  readonly agent: string | null;
}

/** A page's day as a person reads it in a title: Jul 21. */
const dayWord = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/**
 * The journal's versions as stretches of writing on one page: one mark each, at its last version, with how many it
 * holds. A page of another day than `day`, such as a job filling in an older page, says which day it is.
 */
export function journalMarks(versions: readonly Version[], day: string): Activity[] {
  const runs: Version[][] = [];
  for (const v of [...versions].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const run = runs.findLast((r) => r[0]!.day === v.day);
    if (run && v.at.getTime() - run.at(-1)!.at.getTime() <= JOURNAL_GAP_MIN * 60_000) run.push(v);
    else runs.push([v]);
  }
  return runs
    .map((r) => {
      const last = r.at(-1)!;
      const page = last.day === day ? 'Your journal' : `Your journal for ${dayWord(last.day)}`;
      return { id: `journal:${last.id}`, kind: 'made' as const, made: 'journal' as const, at: last.at.toISOString(), title: r.length === 1 ? `${page}, written` : `${page}, written ${r.length} times`, who: [], by: last.agent ?? 'you', href: journalHref(last.slug, { day: last.day }) };
    })
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

export const madeSource: DaySource = {
  name: 'made',
  live: false,
  kinds: ['made'],
  async read(ctx, p, w) {
    const [journal, reports, showcases] = await Promise.all([
      ctx.dbRead.query<Version>(
        `select v.id, v.created_at as at, v.day, ws.slug, v.agent
           from journal_versions v join workspaces ws on ws.id = v.workspace_id
          where ws.org_id = $1 and ws.kind = 'personal' and ws.owner_user_id = $2 and v.created_at >= $3 and v.created_at < $4 and v.rollback_of is null
          order by v.created_at limit $5`,
        [p.orgId, p.userId, w.start, w.end, MADE],
      ),
      ctx.dbRead.query<{ run: string; template: string; at: Date; report: string; area: string }>(
        `select f.run, i.template, f.at, f.report, a.slug as area
           from job_fires f
           join job_installs i on i.id = f.install_id
           join workspaces h on h.org_id = f.org_id and h.owner_user_id = f.person and h.kind = 'personal'
           join workspaces a on a.area_of = h.id and a.disabled_at is null
          where f.org_id = $1 and f.person = $2 and f.report is not null and f.at >= $3 and f.at < $4
          order by f.at limit $5`,
        [p.orgId, p.userId, w.start, w.end, MADE],
      ),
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
    ]);
    return {
      activity: [
        ...journalMarks(journal, w.day),
        ...reports.map((r): Activity => ({ id: `report:${r.run}`, kind: 'made', made: 'report', at: r.at.toISOString(), title: `${r.template} report`, who: [], by: r.template, href: `/w/${encodeURIComponent(r.area)}/${encodeURIComponent(r.report)}` })),
        ...showcases.map((r): Activity => ({ id: `showcase:${r.id}`, kind: 'made', made: 'showcase', at: r.at.toISOString(), title: r.sentence || r.title, who: [], key: r.key, by: r.by === 'job' ? 'the showcase job' : 'you', href: r.file ? showcaseHref(r.key, r.file) : itemHref(r.slug, r.key) })),
      ],
    };
  },
};
