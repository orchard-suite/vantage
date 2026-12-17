/**
 * An order's own page (VAN-5049): what a person asked for, read as the
 * hub carries it. It leads with where the order stands and whose move it
 * is in one sentence, then when agents worked it, what it holds, and its
 * items in the order they run, each with who moves it next. Who moves a
 * item comes from the one fold through the order's stands (ORC-4026), so
 * the page, the wake, and every card say the same mover.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem, type Found } from '../tracking/access.ts';
import { cardOf, people } from '../tracking/read.ts';
import { TOGETHER } from '../tracking/order.ts';
import { orderReach } from '../tracking/order-reach.ts';
import { standsOf, type Stand } from '../tracking/order-stands.ts';
import { isWalkIn } from '../tracking/walk-in.ts';
import { parseCommitTarget } from '../tracking/commit-target.ts';
import { evidenceRows } from './work-evidence.ts';
import { itemUrl } from './work-page.ts';
import { dayOf, dayText } from '../day.ts';
import { marksOf, quietMs, spansOf, workedMs, type OrderMark, type OrderSpan } from './order-activity.ts';

/** Who moves an item next, as the page sorts it: done, the reader's, the hub's once its proof arrives, an agent's now, or someone else's. */
export type GoalLane = 'done' | 'yours' | 'proof' | 'working' | 'others';
export const LANES: readonly GoalLane[] = ['done', 'yours', 'proof', 'working', 'others'];

export interface OrderGoal {
  /** Its place in the order, from 1. */
  readonly n: number;
  readonly key: string;
  readonly title: string;
  readonly url: string;
  readonly state: string;
  readonly lane: GoalLane;
  /** Where it stands, in a sentence. */
  readonly line: string;
  /** Lines of its Done when met, of all. */
  readonly met: number;
  readonly lines: number;
  readonly commits: number;
  readonly released: number;
}

/** The sentence that heads the page, in the tone that colors it. */
export interface OrderHeadline {
  readonly tone: 'done' | 'ok' | 'wait' | 'yours' | 'warn';
  readonly head: string;
  readonly line: string;
}

export interface OrderPage {
  /** The state it stands in: open, held, done, or stopped. */
  readonly at: string;
  /** Whose order it is: the reader's own, or a person by name; none when it has no owner. */
  readonly owner: { readonly you: true } | { readonly you: false; readonly name: string } | null;
  readonly headline: OrderHeadline;
  /** When it was written. */
  readonly asked: string;
  /** The graph's span: when the order was written or its first run began, whichever came first, and now. */
  readonly start: string;
  readonly now: string;
  readonly spans: readonly OrderSpan[];
  readonly marks: readonly OrderMark[];
  /** Agent time on its items, in milliseconds. */
  readonly worked: number;
  /** How long nothing ran, in milliseconds; none while a run is on it. */
  readonly quiet?: number;
  readonly goals: readonly OrderGoal[];
  /** How many items stand in each lane. */
  readonly lanes: Readonly<Record<GoalLane, number>>;
  readonly lines: { readonly met: number; readonly total: number };
  readonly commits: { readonly landed: number; readonly released: number };
  /** Its items run at once, not one at a time. */
  readonly together: boolean;
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** A day after a verb: today and yesterday stand alone, any other day takes "on". */
const on = (at: string): string => { const d = dayText(dayOf(at)); return d === 'today' || d === 'yesterday' ? d : `on ${d}`; };
/** A repository as a person reads it: its last two parts. */
const short = (repo: string): string => repo.split('/').slice(-2).join('/');
const list = (xs: readonly string[]): string => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

function laneOf(cls: string, stands: readonly Stand[]): GoalLane {
  if (cls === 'done' || cls === 'parked') return 'done';
  if (stands.some((s) => s.mine)) return 'yours';
  if (stands.some((s) => s.working)) return 'working';
  if (stands.length && stands.every((s) => s.hub)) return 'proof';
  return 'others';
}

/** Where an item stands: done, built and waiting on the releases its commits lack, or who moves it next. */
function lineOf(lane: GoalLane, since: string, stands: readonly Stand[], unreleased: readonly string[]): string {
  if (lane === 'done') return `Done ${on(since)}.`;
  if (lane === 'proof') return unreleased.length ? `Built. Waits on a release of ${list(unreleased)}.` : 'Built. It finishes on its own when its proof arrives.';
  const s = stands[0];
  if (!s) return 'It waits on work outside this order.';
  return `${cap(s.self ? s.said.self : `waits on ${s.key} (${s.title}), ${s.said.item}`)}.`;
}

function headlineOf(f: Found, goals: readonly OrderGoal[], stuck: string | undefined, note: string | undefined): OrderHeadline {
  const { item } = f;
  const open = goals.filter((g) => g.lane !== 'done');
  const one = goals.length === 1;
  if (item.class === 'done') return { tone: 'done', head: one ? 'Done. Its item finished.' : 'Done. Every item finished.', line: `Finished ${on(item.stateSince)}.` };
  if (item.class === 'parked') return { tone: 'warn', head: 'Stopped.', line: note ? `Why: ${note}` : 'Finished work stays as it is.' };
  if (item.state === 'held') {
    return isWalkIn(item.labels)
      ? { tone: 'wait', head: 'Waiting for room.', line: 'Its program runs as many walk-ins as it allows. It starts once its owner lets it through.' }
      : { tone: 'warn', head: 'Paused.', line: 'Nothing new starts until it is let through. Work already under way keeps going.' };
  }
  if (stuck) return { tone: 'warn', head: "It can't start its items.", line: stuck };
  if (!goals.length) return { tone: 'wait', head: 'Getting ready.', line: 'It has no items yet. They start as soon as they are added.' };
  const yours = open.find((g) => g.lane === 'yours');
  if (yours) return { tone: 'yours', head: 'It waits on you.', line: `Item ${yours.n}: ${yours.line}` };
  const working = open.filter((g) => g.lane === 'working');
  if (working.length) return { tone: 'ok', head: 'Under way.', line: working.length === 1 ? `An agent is working on item ${working[0]!.n}, ${working[0]!.title}.` : `Agents are working on ${working.length} items.` };
  if (open.length && open.every((g) => g.lane === 'proof')) {
    return { tone: 'wait', head: open.length === goals.length ? (one ? 'Almost there. Its item is built.' : 'Almost there. Every item is built.') : 'Almost there.', line: `${open.length === 1 ? 'It finishes' : 'They finish'} on ${open.length === 1 ? 'its' : 'their'} own once the hub sees ${open.length === 1 ? 'it' : 'them'} released. There's nothing for you to do.` };
  }
  const others = open.find((g) => g.lane === 'others');
  if (others) return { tone: 'wait', head: 'Waiting on someone else.', line: `Item ${others.n}: ${others.line}` };
  return { tone: 'ok', head: 'About to start.', line: `Item ${open[0]?.n ?? 1} starts next.` };
}

/** The order's page model, for an item of the order kind. */
export async function orderPageOf(ctx: AppContext, p: Principal, f: Found, now: string = new Date().toISOString()): Promise<OrderPage> {
  const { item } = f;
  const links = item.links.filter((l) => l.rel === 'waits-on' && !l.target.includes(':'));
  // An item is linked by its id; each is read by its key, so the reader's reach decides what shows.
  const keys = new Map((await ctx.dbRead.query<{ id: string; key: string }>('select id, key from item_rows where id = any($1)', [links.map((l) => l.target)])).map((r) => [r.id, r.key]));
  const found: Found[] = [];
  for (const l of links) {
    const key = keys.get(l.target);
    const g = key ? await findItem(ctx, p, key).catch(() => undefined) : undefined;
    if (g) found.push(g);
  }
  const ids = found.map((g) => g.item.id);
  const stands = await standsOf(ctx, item.orgId, p.userId, found.filter((g) => g.item.class !== 'done' && g.item.class !== 'parked').map((g) => g.item.id));
  const slugs = new Map<string, string>();
  for (const g of found) if (!slugs.has(g.item.workspaceId)) slugs.set(g.item.workspaceId, (await ctx.dbRead.query<{ slug: string }>('select slug from workspaces where id = $1', [g.item.workspaceId]))[0]?.slug ?? '');
  const goals: OrderGoal[] = [];
  for (const [i, g] of found.entries()) {
    const card = await cardOf(ctx, p, g, 0);
    const commits = g.item.links.flatMap((l) => { const c = l.rel === 'proof' ? parseCommitTarget(l.target) : undefined; return c ? [c] : []; });
    const carried = new Set(evidenceRows(g.item.links).filter((e) => e.kind === 'release').map((e) => `${e.repository}@${e.sha}`));
    const unreleased = [...new Set(commits.filter((c) => !carried.has(`${c.repository}@${c.sha}`)).map((c) => short(c.repository)))];
    const s = stands.get(g.item.id) ?? [];
    const lane = laneOf(g.item.class, s);
    const crit = card.criteria ?? [];
    goals.push({ n: i + 1, key: g.item.key, title: g.item.title, url: itemUrl(slugs.get(g.item.workspaceId) ?? '', g.item.key), state: card.stateText, lane, line: lineOf(lane, g.item.stateSince, s, unreleased), met: crit.filter((c) => c.tick).length, lines: crit.length, commits: commits.length, released: commits.length - commits.filter((c) => !carried.has(`${c.repository}@${c.sha}`)).length });
  }
  const ownerId = item.owner?.kind === 'user' ? item.owner.id : null;
  const you = ownerId === p.userId;
  const name = you || !ownerId ? undefined : (await people(ctx, [ownerId])).get(ownerId);
  const stuck = item.class === 'in-progress' ? (await orderReach(ctx.dbRead, item, you || !name ? { who: 'you', whose: 'your' } : { who: name, whose: `${name}'s` }))?.why : undefined;
  const note = item.class === 'parked' ? (await ctx.dbRead.query<{ note: string | null }>("select data ->> 'note' as note from item_events where item_id = $1 and type = 'moved' order by position desc limit 1", [item.id]))[0]?.note ?? undefined : undefined;
  const spans = await spansOf(ctx.dbRead, ids, now);
  const quiet = quietMs(spans, now);
  const lanes = Object.fromEntries(LANES.map((l) => [l, goals.filter((g) => g.lane === l).length])) as Record<GoalLane, number>;
  const end = item.class === 'done' || item.class === 'parked' ? item.stateSince : now;
  return {
    at: item.state,
    owner: you ? { you: true } : name ? { you: false, name } : null,
    headline: headlineOf(f, goals, stuck, note),
    asked: item.createdAt,
    // A run that began before the order was written still shows: the graph starts at the earlier.
    start: spans[0] && spans[0].from < item.createdAt ? spans[0].from : item.createdAt,
    now: end,
    spans,
    marks: (await marksOf(ctx.dbRead, ids)).map((m) => ({ ...m, to: found[m.n - 1]?.kind.definition.states.find((x) => x.id === m.to)?.text ?? m.to })),
    worked: workedMs(spans),
    ...(quiet !== undefined && item.class === 'in-progress' ? { quiet } : {}),
    goals,
    lanes,
    lines: { met: goals.reduce((t, g) => t + g.met, 0), total: goals.reduce((t, g) => t + g.lines, 0) },
    commits: { landed: goals.reduce((t, g) => t + g.commits, 0), released: goals.reduce((t, g) => t + g.released, 0) },
    together: item.labels['together'] === TOGETHER,
  };
}
