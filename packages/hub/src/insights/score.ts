/**
 * Each finder's score (VAN-3195). A finding ends one of four ways: acted
 * on, dismissed by a person or an agent, ignored (still open a week after
 * it was made), or ended by the hub because it no longer holds. The score
 * is acted against dismissed and ignored; the hub's own endings count
 * neither way. It is worked out from the findings and their events, and
 * only whether a finder is off is kept. A finder people keep leaving is
 * turned off: its open findings are dismissed with the reason, and each
 * person who held one is told.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { notifyPerson } from '../notify/notify.ts';
import type { Detector } from './detector.ts';
import { dismissByHub } from './insight.ts';

/** Days a finding may sit open before it counts as ignored. */
export const IGNORED_DAYS = 7;
/** The window a score reads, in days. */
export const SCORE_DAYS = 30;
/** The fewest verdicts a finder needs before it can be turned off. */
export const VERDICTS_MIN = 10;
/** A finder whose share of findings acted on is under this is turned off. */
export const ACTED_SHARE_MIN = 0.2;

/** What happened to a finder's findings, as counts. */
export interface Tally {
  readonly made: number;
  readonly acted: number;
  readonly dismissed: number;
  readonly ignored: number;
  readonly ended: number;
  readonly open: number;
}

export interface FinderDay extends Omit<Tally, 'open'> {
  readonly day: string;
}

export interface FinderScore extends Tally {
  readonly id: string;
  readonly about: string;
  /** When and why it is off; null while it runs. */
  readonly off: { readonly at: string; readonly reason: string } | null;
  /** Its findings by the day each was made, oldest first. */
  readonly days: readonly FinderDay[];
}

/** How one finding stands: its finder, the day it was made, and how it ended. */
export interface Verdict {
  readonly detector: string;
  readonly made: Date;
  readonly how: 'acted' | 'dismissed' | 'ignored' | 'ended' | 'open';
}

interface Row {
  readonly detector: string;
  readonly created_at: Date;
  readonly class: string;
  readonly by_hub: boolean;
  /** The hub closed it because its finder was turned off: people had left it. */
  readonly left_off: boolean;
}

/** How one finding stands now. */
export function verdictOf(r: Row, now: Date): Verdict['how'] {
  if (r.class === 'done') return 'acted';
  if (r.class === 'parked') return r.left_off ? 'ignored' : r.by_hub ? 'ended' : 'dismissed';
  return now.getTime() - r.created_at.getTime() >= IGNORED_DAYS * 86_400_000 ? 'ignored' : 'open';
}

/** The findings the hub made in the window, each with how it stands; a finder turned on again counts only what it made since. */
async function verdicts(db: Db, orgId: string, since: Date, now: Date): Promise<Verdict[]> {
  const rows = await db.query<Row>(
    `select i.labels ->> 'detector' as detector, i.created_at, i.class,
            i.class = 'parked' and exists (select 1 from item_events e where e.item_id = i.id and e.type = 'moved' and e.actor_kind = 'system' and e.data ->> 'to' = i.state) as by_hub,
            i.class = 'parked' and exists (select 1 from item_events e where e.item_id = i.id and e.type = 'moved' and e.actor_kind = 'system' and e.data ->> 'to' = i.state and e.data ->> 'note' = f.reason) as left_off
       from items i join item_kinds k on k.id = i.kind_id
       left join finder_switches f on f.org_id = i.org_id and f.detector = i.labels ->> 'detector'
      where i.org_id = $1 and k.root = 'insight' and i.labels ? 'detector' and i.created_at >= greatest($2::timestamptz, coalesce(f.on_at, $2::timestamptz))`,
    [orgId, since],
  );
  return rows.map((r) => ({ detector: r.detector, made: r.created_at, how: verdictOf(r, now) }));
}

const empty = (): { -readonly [K in keyof Tally]: number } => ({ made: 0, acted: 0, dismissed: 0, ignored: 0, ended: 0, open: 0 });

/** Verdicts counted. */
export function tally(vs: readonly Verdict[]): Tally {
  const t = empty();
  for (const v of vs) {
    t.made++;
    t[v.how]++;
  }
  return t;
}

/** Whether a tally turns its finder off: enough verdicts, and too few acted on. */
export function leftAlone(t: Tally): boolean {
  const verdicts = t.acted + t.dismissed + t.ignored;
  return verdicts >= VERDICTS_MIN && t.acted / verdicts < ACTED_SHARE_MIN;
}

/** The words a finder turned off carries, on each finding it dismissed and in the notice. */
export function offReason(about: string, t: Tally): string {
  const left = t.dismissed + t.ignored;
  return `Turned off: Vantage stopped looking for when ${about}. Of its last ${t.acted + left} findings, people acted on ${t.acted} and dismissed or left ${left} (VAN-3195). An admin turns it on again.`;
}

/** The finders that are off now, by id, with when and why. */
export async function switchedOff(db: Db, orgId: string): Promise<Map<string, { at: string; reason: string }>> {
  const rows = await db.query<{ detector: string; off_at: Date; reason: string }>('select detector, off_at, reason from finder_switches where org_id = $1 and off_at is not null', [orgId]);
  return new Map(rows.map((r) => [r.detector, { at: r.off_at.toISOString(), reason: r.reason }]));
}

/** Every finder's score over the last `days`, the ones it runs and the ones it retired or turned off. */
export async function finderScores(db: Db, orgId: string, finders: readonly Pick<Detector, 'id' | 'about'>[], retired: Readonly<Record<string, string>>, opts: { readonly days?: number; readonly now?: Date } = {}): Promise<FinderScore[]> {
  const now = opts.now ?? new Date();
  const days = Math.min(Math.max(1, opts.days ?? SCORE_DAYS), 365);
  const vs = await verdicts(db, orgId, new Date(now.getTime() - days * 86_400_000), now);
  const off = await switchedOff(db, orgId);
  const ids = [...finders.map((f) => f.id), ...Object.keys(retired)];
  return ids.map((id) => {
    const mine = vs.filter((v) => v.detector === id);
    const byDay = new Map<string, Verdict[]>();
    for (const v of mine) (byDay.get(dayOf(v.made)) ?? byDay.set(dayOf(v.made), []).get(dayOf(v.made))!).push(v);
    const why = retired[id];
    return {
      id,
      about: finders.find((f) => f.id === id)?.about ?? 'retired',
      ...tally(mine),
      off: why ? { at: '', reason: `Retired: ${why}` } : (off.get(id) ?? null),
      days: [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, x]) => {
        const { open: _open, ...t } = tally(x);
        return { day, ...t };
      }),
    };
  });
}

/**
 * Turns off each running finder people keep leaving. Answers the finders
 * it turned off.
 */
export async function judgeFinders(ctx: AppContext, orgId: string, finders: readonly Detector[], now = new Date()): Promise<string[]> {
  const vs = await verdicts(ctx.db, orgId, new Date(now.getTime() - SCORE_DAYS * 86_400_000), now);
  const off = await switchedOff(ctx.db, orgId);
  const turned: string[] = [];
  for (const d of finders) {
    if (off.has(d.id)) continue;
    const t = tally(vs.filter((v) => v.detector === d.id));
    if (!leftAlone(t)) continue;
    const closed = await switchOff(ctx, orgId, d, offReason(d.about, t), now);
    ctx.log.warn('insights.finder.off', { orgId, detector: d.id, ...t, closed });
    turned.push(d.id);
  }
  return turned;
}

/** The words a finder an admin turned off carries. */
export function adminOffReason(about: string, why: string | undefined): string {
  return `Turned off by an admin: Vantage stopped looking for when ${about}.${why ? ` ${why.trim().replace(/[.\s]+$/, '')}.` : ''} An admin turns it on again.`;
}

/**
 * Turns one finder off: keeps the switch, dismisses its open findings with
 * the reason, and tells each person who held one, once. Answers how many
 * findings it closed.
 */
export async function switchOff(ctx: AppContext, orgId: string, d: Pick<Detector, 'id' | 'about'>, reason: string, now = new Date()): Promise<number> {
  await ctx.db.query('insert into finder_switches (org_id, detector, off_at, reason) values ($1, $2, $3, $4) on conflict (org_id, detector) do update set off_at = excluded.off_at, reason = excluded.reason', [orgId, d.id, now, reason]);
  const open = await ctx.db.query<{ id: string; owner_id: string | null; owner_kind: string | null; workspace_id: string }>(
    "select i.id, i.owner_id, i.owner_kind, i.workspace_id from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and k.root = 'insight' and i.class = 'not-started' and i.labels ->> 'detector' = $2",
    [orgId, d.id],
  );
  for (const x of open) await dismissByHub(ctx, orgId, x.id, reason, 'its finder was turned off');
  const told = new Map(open.filter((x) => x.owner_kind === 'user' && x.owner_id).map((x) => [x.owner_id!, x.workspace_id]));
  for (const [userId, workspaceId] of told) {
    await notifyPerson(ctx, { orgId, workspaceId, userId, kind: 'insight', title: `Vantage stopped looking for when ${d.about}`, body: reason, once: `finder-off:${d.id}:${now.toISOString()}` });
  }
  return open.length;
}

/** Turns a finder on again: its score starts over from now. Answers whether it was off. */
export async function turnOn(db: Db, orgId: string, detector: string, now = new Date()): Promise<boolean> {
  const rows = await db.query<{ detector: string }>('update finder_switches set off_at = null, reason = null, on_at = $3 where org_id = $1 and detector = $2 and off_at is not null returning detector', [orgId, detector, now]);
  return rows.length > 0;
}
