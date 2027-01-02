/**
 * Whether an agent is on its way back to an item (VAN-5085): what the item
 * waited on has ended, and the hub is handing it to the agent that waited,
 * or starting one with the answer. No run holds the item yet, so without
 * this a page would say that nobody is on it, and offer a start beside the
 * one that is coming. Worked out on read, never stored. It ends when a run
 * takes the item up, and when the wake cannot land: its listener failed, no
 * machine listens for it, or its conversation stopped before it took the
 * item up. Then the item is at rest, and a person may start it again.
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { inHand } from '../sprout/chat-step.ts';
import { ANSWERED_FREE } from './answer-go.ts';
import type { Principal } from '../auth/principal.ts';
import { forecastOf } from '../forecast/plan.ts';
import { reachOf, visibleWhere } from './access.ts';
import { ASKED, PASSED, UNCLAIMED, WAITS } from './facts.ts';
import { HALTED } from './go-goals.ts';
import { atWork, goesHolding } from './go.ts';
import { OPEN_WAIT, WAIT_LINKS } from './sql-rules.ts';
import { parseShipTarget, shipWords } from './ship-target.ts';
import type { ItemState } from './state.ts';
import { WAKE_HELD } from './wake-hold.ts';
import { WAKE_HOLD_MINUTES } from './wake-shape.ts';
import { WOKEN } from './wake.ts';

/** An agent on its way: whose answer it comes back for, when an answer is what ended the wait. */
export interface Waking {
  readonly answeredBy?: string;
  /** The machine its conversation runs on is away, so its message waits there: nothing works the item, though a message is on its way. */
  readonly away?: true;
}

const RECENT = (at: string): string => `${at} > now() - make_interval(mins => ${WAKE_HOLD_MINUTES})`;

/** SQL: the newest wake of the item (aliased `i`) may still land. One no listener picked up waits as long as it holds the item; one that landed has a turn to begin. */
const LANDS = `exists (select 1 from wake_outcomes w where w.org_id = i.org_id and w.item_id = i.id and w.run = i.resume_run
    and w.woke_at = (select max(x.woke_at) from wake_outcomes x where x.org_id = i.org_id and x.item_id = i.id and x.run = i.resume_run)
    and (w.outcome is null or (w.outcome in ('landed', 'turn') and ${RECENT('w.outcome_at')}))
    and not exists (select 1 from sprout_conversations c where c.org_id = i.org_id and c.item_id = i.id and c.works = 'start' and c.state in ('done', 'failed') and c.state_at > w.woke_at
      and not exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state in ('queued', 'taken'))))`;

/** SQL: the wake waits in a Start's conversation on the item (aliased `i`) until its machine is back, however long that is. */
const AWAY = `exists (select 1 from sprout_conversations c join sprout_hosted h on h.conversation_id = c.id where c.org_id = i.org_id and c.item_id = i.id and c.works = 'start' and ${inHand()} and h.away
    and exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state = 'queued'))`;

/** The agent on its way back to the item, if one is. An item with no waiter, wake, or answer to carry costs no read. */
export async function wakingOf(ctx: AppContext, s: ItemState): Promise<Waking | undefined> {
  if (!(s.waiter || s.resume?.woke || s.answer?.go) || s.questions.length || s.class === 'done' || s.class === 'parked') return undefined;
  const row = await maybe<{ by: string | null; away: boolean }>(
    ctx.dbRead,
    `select case when i.answer is not null then (select e.actor_id from item_events e where e.item_id = i.id and e.type = 'answered' order by e.position desc limit 1) end as by, ${AWAY} as away
       from items i where i.id = $1 and ((${WOKEN}) or (${WAKE_HELD} and ${UNCLAIMED} and not ${WAITS} and not ${ASKED} and ${LANDS}) or (i.resume_woke and ${UNCLAIMED} and ${AWAY}) or (${ANSWERED_FREE} and ${RECENT("(i.answer ->> 'at')::timestamptz")}))`,
    [s.id],
  );
  return row ? { ...(row.by ? { answeredBy: row.by } : {}), ...(row.away ? { away: true as const } : {}) } : undefined;
}

/** SQL: a Start's conversation on the item (aliased `i`) has a turn, or a message that begins one. */
export const TURNS = `exists (select 1 from sprout_conversations tc where tc.org_id = i.org_id and tc.item_id = i.id and tc.works = 'start' and ${inHand('tc')}
  and (tc.state = 'working' or exists (select 1 from sprout_queue tq where tq.conversation_id = tc.id and tq.state in ('queued', 'taken'))))`;

/** SQL: the item (aliased `i`) was begun, and nobody works it, holds it, or brings it back: it has no parts, nothing it waits on, no question, and no start that stands on it or above it. */
const ENDED = `(i.class = 'in-progress' and i.waiter is null and i.holders = '[]'::jsonb and ${UNCLAIMED} and not ${WAITS} and not ${ASKED}
  and not exists (select 1 from item_links pl where pl.rel = 'part-of' and pl.target = i.id)
  and not exists (select 1 from items g where g.id in ${goesHolding('i.id')} and not coalesce((g.go ->> 'paused')::boolean, false)))`;

/** The agent that comes back by itself, while what it waits on is still open: its session is the item's waiter, which the hub wakes when the last wait ends, or the item's own start stands, which the hub then opens again. */
export interface ComesBack {
  /** All it waits on is under way with nobody's yes left to give: a job at work, a pipeline, or a release. */
  readonly soon: boolean;
  /** What it waits on now: a person's yes to a job, a job or a release, or other work. */
  readonly on: 'yes' | 'job' | 'work';
  /** That job or release, in words; none for one never read, and for other work. */
  readonly what?: string;
  /** Whose yes it waits on, where that is known: the reader's own or not, and the page it is given on. */
  readonly yes?: { readonly mine: boolean; readonly href?: string };
  /** The day all the work it waits on is likely done, where each piece has a forecast and none has stopped. */
  readonly by?: string;
  /** The items it waits on that are at work now, and those that stopped with nobody on them, by key, as far as the reader may see them. */
  readonly now?: readonly string[];
  readonly stopped?: readonly string[];
}

/** The states of a catalog run that nobody has to press on: its yes was just given, it is in line, or it runs. */
const UNDER_WAY: ReadonlySet<string> = new Set(['decided', 'queued', 'running']);

/**
 * Whether an agent comes back to the item by itself once its waits end, and
 * what it waits on until then; none once they ended, which `wakingOf`
 * answers. Begun work nobody's session waits for still comes back while its
 * own start stands: a wait it was started past does not hold it, and one a
 * person stopped is theirs to start again. An item with neither costs no read.
 */
export async function backOf(ctx: AppContext, s: ItemState, p?: Principal): Promise<ComesBack | undefined> {
  const stands = s.class === 'in-progress' && !!s.go && !s.go.paused && !s.go.walkIn && s.go.held !== 'right';
  if (!(s.waiter || stands) || s.questions.length || s.class === 'done' || s.class === 'parked') return undefined;
  const seen = p ? visibleWhere(await reachOf(ctx, p), 3) : { sql: 'false', params: [] };
  const rows = await ctx.dbRead.query<{ target: string; state: string | null; title: string | null; error: string | null; link: string | null; mine: boolean; key: string | null; stopped: boolean | null }>(
    `select l.target, cr.state, cr.title, cr.error, cr.link, coalesce(lower(cr.decider) = (select lower(u.email) from users u where u.id = $2), false) as mine,
            (select i.key from items i where i.id = l.target and ${seen.sql}) as key,
            (select case when ${atWork('i')} or ${TURNS} then false when ${ENDED} then true end from items i where i.id = l.target) as stopped
       from items i join ${WAIT_LINKS} l on l.item_id = i.id
       left join catalog_runs cr on l.target like 'run:%' and cr.org_id = i.org_id and cr.run_id = split_part(l.target, '#', 2)
      where i.id = $1 and ${UNCLAIMED} and ${OPEN_WAIT}${s.waiter ? '' : ` and not ${PASSED} and not ${HALTED}`} order by l.target`,
    [s.id, p?.userId ?? '', ...seen.params],
  );
  const waits = rows.map((r): ComesBack => {
    const ship = parseShipTarget(r.target);
    if (ship) return { soon: true, on: 'job', what: shipWords(ship) };
    if (!r.target.startsWith('run:')) return { soon: false, on: 'work' };
    const known = !r.error && r.state;
    return { soon: !!known && UNDER_WAY.has(known), on: known === 'awaiting' ? 'yes' : 'job', ...(r.title ? { what: r.title } : {}), ...(known === 'awaiting' ? { yes: { mine: r.mine, ...(r.link ? { href: r.link } : {}) } } : {}) };
  });
  // What the reader can clear now comes first, then whatever nobody works on.
  const first = waits.find((w) => w.yes?.mine) ?? waits.find((w) => !w.soon) ?? waits[0];
  if (first?.on !== 'work') return first;
  const keys = (stopped: boolean): string[] => rows.flatMap((r) => (r.stopped === stopped && r.key ? [r.key] : []));
  const [now, ended] = [keys(false), keys(true)];
  const plan = rows.some((r) => r.stopped) ? undefined : await forecastOf(ctx.db, s.orgId);
  const days = rows.map((r) => plan?.items[r.target]?.p85);
  const by = days.every((d) => d !== undefined) ? days.sort().at(-1) : undefined;
  return { ...first, ...(by ? { by } : {}), ...(now.length ? { now } : {}), ...(ended.length ? { stopped: ended } : {}) };
}
