/**
 * Snooze (VAN-3141): one person takes an item off their own Desk and lists
 * until a time, like a read mark. It changes nothing on the item and moves
 * nobody else's Desk. Something on the item that needs the person wakes it
 * early (wake, called where item notices go out). An item the person owns
 * whose every open part waits on its start day (VAN-3140), and that asks
 * nothing else of them, snoozes itself until the earliest of those days;
 * unsnoozing it keeps it on the Desk until that day. A task follows the
 * work it frees (VAN-3183): while every open item it serves is in no
 * running plan and not started (horizon.ts), it snoozes itself until one
 * of them joins a running plan or starts.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { channelName, type Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { addDays } from '../tracking/due.ts';
import { DATE_WAIT } from '../tracking/facts.ts';
import { findReadable } from '../tracking/access.ts';
import { requirePerson } from '../tracking/apps.ts';
import { PERSON_CHANNEL_PREFIX } from '../tracking/store.ts';
import { once } from '../load/loader.ts';
import { clockOf, dayOf, dayStartOf, instantOf } from '../day.ts';
import type { ItemNoticeKind } from '../tracking/notice-kinds.ts';
import { horizonRule } from '../tracking/horizon.ts';
import { goesHolding } from '../tracking/go.ts';
import { tellStarters } from '../sprout/on-item.ts';

/** One choice a person snoozes with: some hours from now, the start of a day some days on, or the start of the next weekday (1 Monday to 7 Sunday). */
export const SnoozeChoiceSchema = z.union([
  z.object({ label: z.string().trim().min(1).max(40), hours: z.number().int().min(1).max(24) }).strict(),
  z.object({ label: z.string().trim().min(1).max(40), days: z.number().int().min(1).max(365) }).strict(),
  z.object({ label: z.string().trim().min(1).max(40), weekday: z.number().int().min(1).max(7) }).strict(),
]);
export type SnoozeChoice = z.infer<typeof SnoozeChoiceSchema>;

/** A workspace's choices, in the order the menu offers them; a picked day is always offered beside them. */
export const SnoozeChoicesSchema = z.array(SnoozeChoiceSchema).min(1).max(8);

/** The hub's choices, where a workspace's admins set none. */
export const SNOOZE_CHOICES: readonly SnoozeChoice[] = [
  { label: 'Later today', hours: 3 },
  { label: 'Tomorrow', days: 1 },
  { label: 'Next week', weekday: 1 },
];

/** What wakes a snoozed item early: a question to the person, a task given to them or a move it waits on them for, a mention, a run that stopped, the item going overdue, or its time to answer running out. */
export const WAKES: ReadonlySet<ItemNoticeKind> = new Set(['question', 'assigned', 'waiting', 'mention', 'lapsed', 'overdue', 'target']);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A day and a minute; one that names no zone reads on the hub's clock. */
const MINUTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/;

/** A task's kind, in SQL over `tk`. */
const TASK = "tk.root = 'task'";

/** The horizon a task's work must reach before the task is on the Desk. */
const NOW = 'now';

/** The workspace's choices: its own, else the hub's. */
export function choicesOf(settings: unknown): readonly SnoozeChoice[] {
  const own = SnoozeChoicesSchema.safeParse((settings as { snooze?: unknown } | null)?.snooze);
  return own.success ? own.data : SNOOZE_CHOICES;
}

/** When a choice, a day as YYYY-MM-DD, or a minute as YYYY-MM-DDTHH:MM, ends a snooze made now. */
export function untilOf(when: string, choices: readonly SnoozeChoice[], now = Date.now()): Date {
  const today = dayOf(now);
  if (DAY.test(when)) {
    if (Number.isNaN(Date.parse(`${when}T00:00:00Z`))) throw badRequest(`${when} is no day; write it as YYYY-MM-DD`);
    if (when <= today) throw badRequest(`${when} is not after today, ${today}; snooze to a later day`);
    return dayStartOf(when);
  }
  const minute = MINUTE.exec(when);
  if (minute) {
    const at = Date.parse(minute[3] ? when : `${when}Z`);
    if (Number.isNaN(at)) throw badRequest(`${when} is no time; write it as YYYY-MM-DDTHH:MM`);
    const until = minute[3] ? new Date(at) : instantOf(at);
    if (until.getTime() <= now) throw badRequest(`${clockOf(until)} has passed; snooze to a later time`);
    return until;
  }
  const c = choices.find((x) => x.label.toLowerCase() === when.trim().toLowerCase());
  if (!c) throw badRequest(`${when} is no snooze choice here; pick ${choices.map((x) => x.label).join(', ')}, a day as YYYY-MM-DD, or a time as YYYY-MM-DDTHH:MM`);
  if ('hours' in c) return new Date(now + c.hours * 3_600_000);
  if ('days' in c) return dayStartOf(addDays(today, c.days));
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay() || 7;
  return dayStartOf(addDays(today, ((c.weekday - dow + 6) % 7) + 1));
}

/** One item a person snoozed, or that snoozed itself, and when it comes back. */
export interface Snoozed {
  readonly key: string;
  readonly title: string;
  readonly workspace: string;
  /** When it comes back, as an ISO instant; none for a task that follows its work. */
  readonly until?: string;
  /** It snoozed itself: every open part waits on its start day. */
  readonly auto?: true;
  /** A task that snoozed itself while the work it frees is not now: the first such work, which brings it back when it moves to now. */
  readonly follows?: { readonly key: string; readonly title: string };
}

/** How long Unsnooze keeps a task that follows its work on the Desk. */
const KEPT_DAYS = 365;

/** The answer to a snooze or an unsnooze, in one line. */
export interface SnoozeAnswer {
  readonly status: 'done' | 'unchanged';
  readonly key: string;
  readonly line: string;
}

/** Tells the person's other open pages that what waits on them changed, so a snooze shows the same on each, and on the line of the chat that started the work. */
async function tellPages(ctx: AppContext, p: Principal, itemId: string): Promise<void> {
  await ctx.db.notify(channelName(PERSON_CHANNEL_PREFIX, p.userId!), '{"items":true}');
  await tellStarters(ctx.db, [itemId]);
}

/** Takes the item off the caller's Desk and lists until `when`: a choice of its workspace's, a day, or a minute. */
export async function snooze(ctx: AppContext, p: Principal, ref: string, when: string): Promise<SnoozeAnswer> {
  requirePerson(p, 'snoozing an item');
  const f = await findReadable(ctx, p, ref);
  if (f.item.class === 'done' || f.item.class === 'parked') throw badRequest(`${f.item.key} is closed; only open work snoozes`);
  const settings = (await ctx.db.query<{ settings: unknown }>('select settings from workspaces where id = $1', [f.item.workspaceId]))[0]?.settings;
  const until = untilOf(when, choicesOf(settings));
  await ctx.db.query(
    `insert into item_snoozes (user_id, item_id, org_id, until, awake) values ($1, $2, $3, $4, false)
     on conflict (user_id, item_id) do update set until = excluded.until, awake = false, at = now()`,
    [p.userId, f.item.id, p.orgId, until],
  );
  await tellPages(ctx, p, f.item.id);
  ctx.log.info('item.snoozed', { item: f.item.key, until: until.toISOString() });
  return { status: 'done', key: f.item.key, line: `${f.item.key} is snoozed until ${clockOf(until)}; a question, a task, a mention, a stopped run, or going overdue brings it back sooner` };
}

/** Brings the item back to the caller's Desk now; one that snoozed itself stays until the day it would have come back. */
export async function unsnooze(ctx: AppContext, p: Principal, ref: string): Promise<SnoozeAnswer> {
  requirePerson(p, 'unsnoozing an item');
  const f = await findReadable(ctx, p, ref);
  const gone = await ctx.db.query('delete from item_snoozes where user_id = $1 and item_id = $2 and not awake and until > now() returning 1', [p.userId, f.item.id]);
  // One that snoozed itself stays awake until the day it would have come back; a task that follows its work, for a year.
  const self = (await snoozedFor(ctx.db, p, [f.item.key])).get(f.item.key);
  const auto = self?.until ?? (self?.follows ? new Date(Date.now() + KEPT_DAYS * 86_400_000).toISOString() : undefined);
  if (auto) await ctx.db.query(`insert into item_snoozes (user_id, item_id, org_id, until, awake) values ($1, $2, $3, $4, true) on conflict (user_id, item_id) do update set until = excluded.until, awake = true, at = now()`, [p.userId, f.item.id, p.orgId, auto]);
  if (!gone.length && !auto) return { status: 'unchanged', key: f.item.key, line: `unchanged: ${f.item.key} is not snoozed` };
  await tellPages(ctx, p, f.item.id);
  ctx.log.info('item.unsnoozed', { item: f.item.key, auto: !!auto });
  return { status: 'done', key: f.item.key, line: `${f.item.key} is back in your Inbox` };
}

/** Wakes the items these people snoozed, when a notice that needs them goes out on it; a notice of another kind wakes nothing. */
export async function wake(db: Db, orgId: string, key: string, kind: ItemNoticeKind, userIds: readonly string[]): Promise<void> {
  if (!WAKES.has(kind) || !userIds.length) return;
  // A step that needs them wakes the work that waits on it, too.
  await db.query(
    `delete from item_snoozes s using item_rows i where i.org_id = $1 and i.key = $2 and s.user_id = any($3::text[]) and not s.awake
       and (s.item_id = i.id or exists (select 1 from item_links l where l.item_id = s.item_id and l.rel = 'waits-on' and l.target = i.id))`,
    [orgId, key, [...userIds]],
  );
}

/** What the person has snoozed now, by key, and when each item that came back from a snooze of theirs came back. */
export interface Snoozes {
  readonly now: Map<string, Snoozed>;
  readonly back: Map<string, string>;
}

/**
 * The person's snoozes: their own that have not run out, and among
 * `candidates` (keys of their Desk and lists that ask nothing else of them)
 * each that snoozed itself, unless they unsnoozed it; and each of their own
 * that ran out, with when, so the item comes back as new.
 */
export async function snoozesOf(db: Db, p: Pick<Principal, 'orgId' | 'userId' | 'teamIds'>, candidates: readonly string[]): Promise<Snoozes> {
  // The rail's count, the page, and its map each ask within one request.
  return once(`snoozes\n${p.userId}\n${candidates.join('\n')}`, ['item_snoozes', 'item_rows', 'item_links'], () => readSnoozes(db, p, candidates));
}

async function readSnoozes(db: Db, p: Pick<Principal, 'orgId' | 'userId' | 'teamIds'>, candidates: readonly string[]): Promise<Snoozes> {
  const rows = await db.query<{ key: string; title: string; workspace: string; until: Date | null; awake: boolean | null; day: string | null; work: string | null; work_title: string | null }>(
    `with own as (select s.item_id, s.until, s.awake from item_snoozes s where s.user_id = $1),
          auto as (
            select pa.id, min(i.labels ->> 'start') as day
              from items pa join items i on i.parent_id = pa.id and i.class not in ('done', 'parked')
             where pa.org_id = $2 and pa.key = any($3::text[]) and pa.class not in ('done', 'parked')
               and not exists (select 1 from own where own.item_id = pa.id and own.until > now())
               and ((pa.owner_kind = 'user' and pa.owner_id = $1) or (pa.owner_kind = 'team' and pa.owner_id = any($4::text[])))
             group by pa.id having bool_and(${DATE_WAIT})),
          follows as (
            select t.id, (array_agg(wk.key order by wk.key))[1] as work, (array_agg(wk.title order by wk.key))[1] as work_title
              from items t join item_kinds tk on tk.id = t.kind_id
              join lateral (select t.parent_id as id where t.parent_id is not null union select l.item_id from item_links l where l.rel = 'waits-on' and l.target = t.id) up_to on true
              join items wk on wk.id = up_to.id and wk.class not in ('done', 'parked')
              cross join lateral (select ${horizonRule('wk')} as horizon) h
             where t.org_id = $2 and t.key = any($3::text[]) and t.class not in ('done', 'parked') and ${TASK}
               and not exists (select 1 from own where own.item_id = t.id and own.until > now())
               and ((t.owner_kind = 'user' and t.owner_id = $1) or (t.owner_kind = 'team' and t.owner_id = any($4::text[])))
             group by t.id having bool_and(h.horizon is not null and h.horizon <> '${NOW}' and wk.class = 'not-started' and not exists ${goesHolding('wk.id')}))
     select x.key, x.title, w.slug as workspace, own.until, own.awake, auto.day, follows.work, follows.work_title
       from items x join workspaces w on w.id = x.workspace_id
       left join own on own.item_id = x.id left join auto on auto.id = x.id left join follows on follows.id = x.id
      where x.id in (select item_id from own union select id from auto union select id from follows) and x.class not in ('done', 'parked')
      order by x.key`,
    [p.userId, p.orgId, [...candidates], [...p.teamIds]],
  );
  const now = new Map<string, Snoozed>();
  const back = new Map<string, string>();
  const at = Date.now();
  for (const r of rows) {
    const live = !!r.until && r.until.getTime() > at;
    if (live && !r.awake) now.set(r.key, { key: r.key, title: r.title, workspace: r.workspace, until: r.until!.toISOString() });
    else if (r.day) now.set(r.key, { key: r.key, title: r.title, workspace: r.workspace, until: dayStartOf(r.day).toISOString(), auto: true });
    else if (r.work && !(live && r.awake)) now.set(r.key, { key: r.key, title: r.title, workspace: r.workspace, follows: { key: r.work, title: r.work_title ?? r.work } });
    else if (r.until && !live && !r.awake) back.set(r.key, r.until.toISOString());
  }
  return { now, back };
}

/** What the person has snoozed now, by key. */
export async function snoozedFor(db: Db, p: Pick<Principal, 'orgId' | 'userId' | 'teamIds'>, candidates: readonly string[]): Promise<Map<string, Snoozed>> {
  return (await snoozesOf(db, p, candidates)).now;
}

/** A snooze's end as a person reads it: a time today, else its day, with the time when it is not the day's start. */
export function untilText(until: string, today = dayOf()): string {
  const at = clockOf(until);
  return at.startsWith(today) ? `later today, ${at.slice(11)}` : at.slice(11, 16) === '00:00' ? at.slice(0, 10) : `${at.slice(0, 10)}, ${at.slice(11)}`;
}

