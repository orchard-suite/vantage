/**
 * How the work of an item's builder went (VAN-5106): each stretch it worked,
 * and what it waited on between two of them and since the last. Read from
 * its own conversations and the item's history each time, and kept nowhere.
 *
 * A stretch is the work a person would call one go. So a turn a limit cut
 * short that the hub started again, a short job the builder ran and waited
 * for, and a pause of a moment are all inside one stretch. A question it
 * stopped on ends one, and so does a job that kept it idle for long: only
 * work counts as worked. It holds no words of the conversation and no money:
 * whoever reads the item reads this.
 */
import { RULES } from '@vantage/layout/style';
import type { Pause, PauseOn, Stretch } from '@vantage/layout/folded-lane';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Found } from '../tracking/access.ts';
import { parseShipTarget } from '../tracking/ship-target.ts';
import type { Owner } from '../tracking/state.ts';

const MINUTE = 60_000;
/** A pause this short is part of the work. */
const BREATH = 2 * MINUTE;
/** A question answered this soon never stopped the work. */
const QUICK = MINUTE;
/** The hub starts cut work again within this long; later than that, it waited. */
const AGAIN = 10 * MINUTE;
/** A job it waits for this long is part of the work; past that, it waited. */
const PATIENT = 10 * MINUTE;

/** One fact of a builder's conversation, as the fold reads it. */
export interface WorkMark {
  readonly chat: string;
  readonly at: number;
  readonly kind: 'turn.started' | 'turn.ended' | 'ask' | 'ask.answered' | 'act.held' | 'act.settled' | 'task.started' | 'task.ended' | 'sent';
  /** The ask, act, or job it is about. */
  readonly ref?: string;
  /** A turn that a limit or an error cut short. */
  readonly cut?: boolean;
  /** A message the hub sent, not a person. */
  readonly hub?: boolean;
}
/** A builder's conversation: whether it is at work now, and when it last moved. */
export interface WorkChat {
  readonly id: string;
  /** Its person is the reader, so a question in it is theirs. */
  readonly own: boolean;
  readonly working: boolean;
  readonly last: number;
}
/** What the item itself waited on, and when. */
export interface WorkWait {
  readonly from: number;
  readonly to?: number;
  readonly on: PauseOn;
}
export interface WorkFacts {
  readonly chats: readonly WorkChat[];
  readonly marks: readonly WorkMark[];
  /** Steps, a count for each minute since the epoch. */
  readonly steps: readonly (readonly [minute: number, count: number])[];
  readonly waits: readonly WorkWait[];
  /** The item is still open, so an idle builder waits on something. */
  readonly open: boolean;
  /** How many steps make a stretch a long one. */
  readonly long: number;
  readonly now: number;
}

interface Span {
  from: number;
  to: number;
  /** It runs now. */
  open: boolean;
  chat: string;
  /** It ended part way. */
  cut: boolean;
  restarts: number;
}

/** From each opening mark to the one that closes it, or to nothing. */
function intervals(marks: readonly WorkMark[], opens: WorkMark['kind'], closes: WorkMark['kind']): { from: number; to?: number; chat: string }[] {
  const out: { from: number; to?: number; chat: string }[] = [];
  const at = new Map<string, number>();
  for (const m of marks) {
    const key = `${m.chat}:${m.ref ?? ''}`;
    if (m.kind === opens) at.set(key, out.push({ from: m.at, chat: m.chat }) - 1);
    else if (m.kind === closes && at.has(key)) {
      out[at.get(key)!]!.to = m.at;
      at.delete(key);
    }
  }
  return out;
}

/** How much of a window the intervals cover, each counted whole. */
const covers = (spans: readonly { from: number; to?: number }[], from: number, to: number): number => Math.max(0, ...spans.map((s) => Math.min(s.to ?? to, to) - Math.max(s.from, from)));

/** The turns as spans, each without the time it stood on a question. */
function turnsOf(f: WorkFacts, asks: readonly { from: number; to?: number; chat: string }[]): Span[] {
  const out: Span[] = [];
  for (const c of f.chats) {
    let start: number | undefined;
    const close = (to: number, open: boolean, cut: boolean): void => {
      let from = start!;
      start = undefined;
      for (const a of asks) {
        const until = a.to ?? (open ? f.now : to);
        if (a.chat !== c.id || a.from < from || a.from > to || until - a.from < QUICK) continue;
        out.push({ from, to: a.from, open: false, chat: c.id, cut: false, restarts: 0 });
        from = Math.min(until, to);
        if (!a.to) return;
      }
      if (to > from || open) out.push({ from, to, open, chat: c.id, cut, restarts: 0 });
    };
    for (const m of f.marks) {
      if (m.chat !== c.id) continue;
      if (m.kind === 'turn.started') {
        // A turn whose end was never written ended where the next began.
        if (start !== undefined) close(m.at, false, true);
        start = m.at;
      } else if (m.kind === 'turn.ended' && start !== undefined) close(m.at, false, !!m.cut);
    }
    if (start !== undefined) close(c.working ? f.now : Math.max(start, c.last), c.working, !c.working);
  }
  return out.sort((a, b) => a.from - b.from || a.to - b.to);
}

/** What a wait is said to be on where several are open at once: the first of these that is. */
const FIRST: readonly PauseOn[] = ['you', 'person', 'work', 'job'];

/** The time between two stretches, cut where what it waited on changed. A part of a moment belongs to the longer one beside it. */
function pausesIn(waits: readonly WorkWait[], from: number, to: number): { from: number; to: number; on: PauseOn }[] {
  const cuts = [...new Set([from, ...waits.flatMap((w) => [w.from, w.to ?? to]).filter((t) => t > from && t < to), to])].sort((a, b) => a - b);
  const out: { from: number; to: number; on: PauseOn }[] = [];
  const add = (g: { from: number; to: number; on: PauseOn }): void => {
    const last = out.at(-1);
    if (last?.on === g.on) last.to = g.to;
    else out.push({ ...g });
  };
  for (const [i, a] of cuts.slice(0, -1).entries()) {
    const b = cuts[i + 1]!;
    add({ from: a, to: b, on: FIRST.find((on) => waits.some((w) => w.on === on && w.from <= a && (w.to ?? to) >= b)) ?? 'rest' });
  }
  for (;;) {
    const i = out.length > 1 ? out.reduce((least, g, n) => (g.to - g.from < out[least]!.to - out[least]!.from ? n : least), 0) : -1;
    const g = out[i];
    if (!g || g.to - g.from >= BREATH) return out;
    const [before, after] = [out[i - 1], out[i + 1]];
    const on = (!after || (before && before.to - before.from >= after.to - after.from) ? before : after)!.on;
    for (const x of out.splice(0).map((x, n) => (n === i ? { ...x, on } : x))) add(x);
  }
}

/** The stretches of an item's builder, oldest first, and what it waited on after each. */
export function foldStretches(f: WorkFacts): Stretch[] {
  const asks = intervals(f.marks, 'ask', 'ask.answered');
  const acts = intervals(f.marks, 'act.held', 'act.settled');
  const jobs = intervals(f.marks, 'task.started', 'task.ended');
  const own = new Map(f.chats.map((c) => [c.id, c.own]));
  const spans: Span[] = [];
  for (const t of turnsOf(f, asks)) {
    const last = spans.at(-1);
    const gap = last ? t.from - last.to : 0;
    const asked = last ? covers(asks, last.to, t.from) >= QUICK : false;
    // The hub started it again: nobody wrote between the two.
    const again = !!last?.cut && gap <= AGAIN && !f.marks.some((m) => m.kind === 'sent' && !m.hub && m.chat === t.chat && m.at >= last.to && m.at <= t.from);
    if (!last || asked || (gap > BREATH && !again && (gap > PATIENT || covers(jobs, last.to, t.from) < gap / 2))) spans.push({ ...t });
    else {
      if (again) last.restarts += 1;
      if (t.to >= last.to) Object.assign(last, { to: t.to, open: t.open, cut: t.cut, chat: t.chat });
    }
  }
  const end = spans.at(-1);
  // Its turn ended a moment ago, and a job it started still runs: it goes on when that ends.
  const chat = end && f.chats.find((c) => c.id === end.chat);
  if (end && !end.open && f.open && f.now - end.to <= PATIENT && chat && jobs.some((j) => j.to === undefined && j.chat === chat.id)) Object.assign(end, { to: f.now, open: true });

  const during = (a: { from: number; to?: number }, on: PauseOn): WorkWait => ({ from: a.from, ...(a.to !== undefined ? { to: a.to } : {}), on });
  const held = [...[...asks, ...acts].map((a) => during(a, own.get(a.chat) ? 'you' : 'person')), ...jobs.map((j) => during(j, 'job'))];
  const all = [...held, ...f.waits];
  const iso = (ms: number): string => new Date(ms).toISOString();
  return spans.map((s, i): Stretch => {
    const next = spans[i + 1];
    const until = next?.from ?? (f.open && !s.open ? f.now : undefined);
    const gaps = until !== undefined && until - s.to > (next ? 0 : QUICK) ? pausesIn(all, s.to, until) : [];
    const then = gaps.map((g, n): Pause => ({ from: iso(g.from), ...(next || n < gaps.length - 1 ? { to: iso(g.to) } : {}), on: g.on }));
    return { from: iso(s.from), ...(s.open ? {} : { to: iso(s.to) }), ...stepsIn(f, s.from, s.to), ...(s.restarts ? { restarts: s.restarts } : {}), ...(then.length ? { then } : {}) };
  });
}

/** A stretch's steps, a count for each few minutes, and since when they are many. */
function stepsIn(f: WorkFacts, from: number, to: number): Pick<Stretch, 'steps' | 'long'> {
  const size = RULES.roadmap.foldedLane.bucket * MINUTE;
  const steps: number[] = Array.from({ length: Math.max(1, Math.ceil((to - from) / size)) }, () => 0);
  let sum = 0;
  let long: number | undefined;
  for (const [minute, count] of f.steps) {
    const at = minute * MINUTE;
    // A step sits in the minute it began, so the stretch's first and last minutes count whole.
    if (at + MINUTE <= from || at > to) continue;
    const i = Math.min(steps.length - 1, Math.max(0, Math.floor((at - from) / size)));
    steps[i]! += count;
    sum += count;
    if (long === undefined && sum > f.long) long = Math.max(from, at);
  }
  return { steps, ...(long !== undefined ? { long: new Date(long).toISOString() } : {}) };
}

const MARKS = ['turn.started', 'turn.ended', 'ask', 'ask.answered', 'act.held', 'act.settled', 'task.started', 'task.ended', 'sent'] as const;

interface ChatRow {
  readonly id: string;
  readonly item_id: string;
  readonly user_id: string;
  readonly state: string;
  readonly last: Date;
}
const CHATS = "select id, item_id, user_id, state, coalesce(state_at, updated_at) as last from sprout_conversations where org_id = $1 and works = 'start' and job_run is null and host is not null";

/** What builders' conversations hold of how they worked: their marks, and their steps by the minute. */
async function marksOf(ctx: AppContext, ids: readonly string[]): Promise<{ marks: WorkMark[]; steps: { chat: string; minute: number; n: number }[] }> {
  const [marks, steps] = await Promise.all([
    ctx.dbRead.query<{ chat: string; at: Date; kind: WorkMark['kind']; ref: string | null; cut: boolean; hub: boolean }>(
      `select e.conversation_id as chat, e.at, e.body ->> 'kind' as kind, coalesce(e.body ->> 'ask', e.body ->> 'act', e.body ->> 'task') as ref,
              (e.body ? 'limit' or e.body ->> 'outcome' = 'failed') as cut, (e.body ? 'hub') as hub
         from sprout_events e
        where e.conversation_id = any($1::text[]) and e.body ->> 'kind' = any($2::text[])
          and (e.body ->> 'kind' <> 'task.started' or (e.body ->> 'background')::boolean)
        order by e.at, e.seq`,
      [ids, MARKS],
    ),
    ctx.dbRead.query<{ chat: string; minute: number; n: number }>(
      `select conversation_id as chat, floor(extract(epoch from at) / 60)::int as minute, count(*)::int as n from sprout_events
        where conversation_id = any($1::text[]) and body ->> 'kind' = 'tool.started' and not body ? 'parent' group by 1, 2 order by 2`,
      [ids],
    ),
  ]);
  return { marks: marks.map((m) => ({ chat: m.chat, at: m.at.getTime(), kind: m.kind, ...(m.ref ? { ref: m.ref } : {}), cut: m.cut, hub: m.hub })), steps };
}

const workChat = (c: ChatRow, reader: string): WorkChat => ({ id: c.id, own: c.user_id === reader, working: c.state === 'working', last: c.last.getTime() });

/** The stretches of the builder the hub runs for an item, oldest first; none for work no such builder took. */
export async function stretchesOf(ctx: AppContext, p: Principal, f: Found, now: number = Date.now()): Promise<Stretch[]> {
  const chats = await ctx.dbRead.query<ChatRow>(`${CHATS} and item_id = $2`, [f.item.orgId, f.item.id]);
  if (!chats.length) return [];
  const [{ marks, steps }, events, runs] = await Promise.all([
    marksOf(ctx, chats.map((c) => c.id)),
    ctx.dbRead.query<{ at: Date; type: string; data: { id?: string; asked?: string; to?: readonly Owner[]; rel?: string; target?: string }; ended: Date | null }>(
      `select e.at, e.type, e.data, case when e.type = 'linked' then (select w.state_since from items w where w.id = e.data ->> 'target' and w.class in ('done', 'parked')) end as ended
         from item_events e
        where e.item_id = $1 and (e.type in ('asked', 'answered', 'withdrawn', 'waited') or (e.type in ('linked', 'unlinked') and e.data ->> 'rel' = 'waits-on'))
        order by e.position`,
      [f.item.id],
    ),
    ctx.dbRead.query<{ target: string; mine: boolean }>(
      `select l.target, coalesce(lower(cr.decider) = (select lower(u.email) from users u where u.id = $3), false) as mine from item_links l join catalog_runs cr on cr.org_id = $2 and cr.run_id = split_part(l.target, '#', 2)
        where l.item_id = $1 and l.rel = 'waits-on' and l.target like 'run:%' and cr.state = 'awaiting' and cr.ended_at is null`,
      [f.item.id, f.item.orgId, p.userId],
    ),
  ]);
  const yes = new Map(runs.map((r) => [r.target, r.mine]));
  return foldStretches({
    chats: chats.map((c) => workChat(c, p.userId)),
    marks,
    steps: steps.map((s) => [s.minute, s.n] as const),
    waits: waitsOf(events, yes, p),
    open: f.item.class !== 'done' && f.item.class !== 'parked',
    long: ctx.config.SPROUT_TURN_STEPS,
    now,
  });
}

/** How every item builders worked in a span went, by item: the stretches that began in it, with no word of what came between. */
export async function stretchesIn(ctx: AppContext, orgId: string, from: Date, until: Date, now: number = Date.now()): Promise<Map<string, Stretch[]>> {
  const chats = await ctx.dbRead.query<ChatRow>(`${CHATS} and item_id is not null and created_at < $3 and coalesce(state_at, updated_at) >= $2`, [orgId, from, until]);
  if (!chats.length) return new Map();
  const { marks, steps } = await marksOf(ctx, chats.map((c) => c.id));
  const out = new Map<string, Stretch[]>();
  const byItem = new Map<string, ChatRow[]>();
  for (const c of chats) byItem.set(c.item_id, [...(byItem.get(c.item_id) ?? []), c]);
  for (const [item, own] of byItem) {
    const ids = new Set(own.map((c) => c.id));
    const all = foldStretches({ chats: own.map((c) => workChat(c, '')), marks: marks.filter((m) => ids.has(m.chat)), steps: steps.flatMap((x) => (ids.has(x.chat) ? [[x.minute, x.n] as const] : [])), waits: [], open: false, long: ctx.config.SPROUT_TURN_STEPS, now });
    const held = all.filter((x) => Date.parse(x.from) >= from.getTime() && Date.parse(x.from) < until.getTime());
    if (held.length) out.set(item, held);
  }
  return out;
}

/** What the item's history says it waited on: each question, and each thing it was linked to wait for. */
function waitsOf(events: readonly { at: Date; type: string; data: { id?: string; asked?: string; to?: readonly Owner[]; target?: string }; ended: Date | null }[], yes: ReadonlyMap<string, boolean>, p: Principal): WorkWait[] {
  const open = new Map<string, { from: number; to?: number; on: PauseOn }>();
  const out: { from: number; to?: number; on: PauseOn }[] = [];
  const begin = (key: string, w: { from: number; to?: number; on: PauseOn }): void => {
    out.push(w);
    open.set(key, w);
  };
  for (const e of events) {
    const at = e.at.getTime();
    const key = e.data.asked ?? e.data.id ?? e.data.target ?? '';
    if (e.type === 'asked') begin(key, { from: at, on: (e.data.to ?? []).some((o) => o.kind === 'user' && o.id === p.userId) ? 'you' : 'person' });
    else if (e.type === 'linked') {
      const target = e.data.target ?? '';
      // A run that waits for a yes now is a person's to end; the rest are jobs at work, and other items.
      const on: PauseOn = yes.has(target) ? (yes.get(target) ? 'you' : 'person') : target.startsWith('run:') || parseShipTarget(target) ? 'job' : 'work';
      begin(key, { from: at, ...(e.ended ? { to: Math.max(at, e.ended.getTime()) } : {}), on });
    } else {
      const was = open.get(key);
      if (was && was.to === undefined) was.to = at;
      open.delete(key);
    }
  }
  return out;
}
