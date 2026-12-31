/**
 * Reads a person's day (VAN-3157): every source at once. The hub's own are
 * read when asked. The live ones answer from the hub's copy of the day
 * (VAN-3192), which the worker reads as the person through one session at
 * the runtime's gate; a day with no copy yet is read that way at once and
 * kept. The log and the metrics keep shapes and counts only.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { auditViewRead } from '../auth/view-as.ts';
import { badRequest } from '../http.ts';
import { dayOf, instantOf } from '../day.ts';
import { answerOf, gateCall, ownLimit, signInLink } from '../live/gate.ts';
import { endLive, openLive, type LiveOpen } from '../live/session.ts';
import { heldBack } from '../live/switches.ts';
import { copyOf, keepCopy, wantCopy, type LiveRead } from './copy.ts';
import type { Activity, DaySource, DayWindow, ProductCall, SourceGap, SourceTools } from './activity.ts';
import { asksSource } from './sources/asks.ts';
import { itemsSource } from './sources/items.ts';
import { runsSource } from './sources/runs.ts';
import { microsoftSource } from './sources/microsoft.ts';
import { teamsSource } from './sources/microsoft-teams.ts';
import { channelsSource } from './sources/microsoft-channels.ts';
import { settledSource } from './sources/settled.ts';
import { madeSource } from './sources/made.ts';
import { callsSource } from './sources/calls.ts';
import type { Line } from './phone.ts';

/** Every source of a day, in the order their gaps are told. */
export const SOURCES: readonly DaySource[] = [itemsSource, asksSource, settledSource, runsSource, madeSource, microsoftSource, teamsSource, channelsSource, callsSource];

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The instants a day of the estate's calendar runs between; today when no day is named. */
export function windowOf(day: string = dayOf()): DayWindow {
  if (!DAY.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) throw badRequest(`${day} is not a day; a day is YYYY-MM-DD`);
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return { day, start: instantOf(Date.UTC(y, m - 1, d)), end: instantOf(Date.UTC(y, m - 1, d + 1)) };
}

/** A source with nothing to say. */
export interface DayGap {
  readonly source: string;
  readonly gap: SourceGap;
  readonly signIn?: string;
}

/** The gaps a person is told: a source of the person's own that has nothing for them, such as one on no call queue, is no gap to them. */
export const toldGaps = (gaps: readonly DayGap[]): readonly DayGap[] => gaps.filter((g) => g.gap !== 'off' || !SOURCES.find((s) => s.name === g.source)?.own);

/** What a day read came to: its activity, and each source that had nothing to say, with why. */
export interface DayRead {
  readonly day: string;
  readonly activity: readonly Activity[];
  /** Each source that had nothing to say, with why, and where the person signs in when that is why. */
  readonly gaps: readonly DayGap[];
  /** The call queues the person answers or runs. */
  readonly lines: readonly Line[];
  /** When it was read. */
  readonly at: string;
}

/**
 * The person's reads at a product: each tool that acts as them there and
 * changes nothing. A call goes to the tool that reached its path last, and
 * else tries each in turn: the gate refuses a path a tool does not reach
 * before any call is made, so a miss costs no call to the product.
 */
export function productReads(ctx: AppContext, p: Pick<Principal, 'surface'>, live: LiveOpen, source: string): SourceTools['reads'] {
  const route = new Map<string, string>();
  return (host) => {
    const tools = live.tools.filter((t) => t.tier === 'person' && t.product === host && !t.changes).map((t) => t.id);
    if (!tools.length) return undefined;
    const call: ProductCall = async (path, query, file) => {
      const family = path.split('/').slice(0, 4).join('/');
      const known = route.get(family);
      for (const id of known ? [known, ...tools.filter((t) => t !== known)] : tools) {
        const got = await gateCall(ctx, live, id, { path, ...(query ? { query } : {}), ...(file ? { save: true } : {}) }, ownLimit(p));
        const state = 'said' in got ? (got.said.consent ? 'sign-in' : got.said.state) : 'ended' in got ? 'ended' : 'unreachable';
        ctx.metrics.dayCalls.add(1, { source, state });
        if (!('said' in got)) throw new Error(`the gate did not answer: ${'unreachable' in got ? got.unreachable : 'the session ended'}`);
        if (got.said.consent) throw new SignIn();
        if (got.said.state === 'refused') continue;
        route.set(family, id);
        const a = answerOf(got.said.text);
        let body: unknown;
        try {
          body = a.body ? JSON.parse(a.body) : undefined;
        } catch {
          body = a.body;
        }
        return { status: a.status, body, said: got.said, ...(got.said.file ? { file: got.said.file } : {}) };
      }
      throw new Error(`no read of yours on ${host} reaches ${family}`);
    };
    return call;
  };
}

/** The person has not signed in for the tools that act as them. */
export class SignIn extends Error {
  constructor() {
    super('the person has not signed in for their tools yet');
  }
}

async function readSource(ctx: AppContext, p: Principal, w: DayWindow, s: DaySource, tools: SourceTools): Promise<Omit<LiveRead, 'source'>> {
  const link = (): { signIn?: string } => {
    const at = tools.person ? signInLink(ctx, tools.person) : undefined;
    return at ? { signIn: at } : {};
  };
  const started = performance.now();
  const log = ctx.log.child({ task: 'day.read', source: s.name, userId: p.userId });
  let outcome = 'read';
  try {
    if (s.live && !s.own && tools.gap) {
      outcome = tools.gap;
      return { activity: [], gap: tools.gap, ...(tools.gap === 'sign-in' ? link() : {}) };
    }
    const got = await s.read(ctx, p, w, tools);
    if (got.gap) outcome = got.gap;
    log.info('day.read', { day: w.day, rows: got.activity.length, gap: got.gap, ms: Math.round(performance.now() - started) });
    return got.gap === 'sign-in' ? { ...got, ...link() } : got;
  } catch (err) {
    outcome = err instanceof SignIn ? 'sign-in' : 'failed';
    log.warn('day.read.failed', { day: w.day, outcome, error: (err as Error).message });
    return outcome === 'sign-in' ? { activity: [], gap: 'sign-in', ...link() } : { activity: [], gap: 'failed' };
  } finally {
    ctx.metrics.dayReads.add(1, { source: s.name, outcome });
    ctx.metrics.dayReadTime.record((performance.now() - started) / 1000, { source: s.name });
  }
}

/** Opens the person's tools when a source needs them, and says why there are none when there are none. */
export async function withTools<T>(ctx: AppContext, p: Principal, use: (tools: (source: string) => SourceTools) => Promise<T>): Promise<T> {
  const opened = await openLive(ctx, { orgId: p.orgId, userId: p.userId, conversationId: p.conversation });
  if (!opened) return use(() => ({ reads: () => undefined, gap: 'off' }));
  if ('failed' in opened) return use(() => ({ reads: () => undefined, gap: 'failed' }));
  const live = opened.open;
  try {
    const behind = await heldBack(ctx.db, p.orgId);
    return await use((source) => ({ reads: productReads(ctx, p, live, source), person: live.person, behind, ...(live.grant ? {} : { gap: 'sign-in' as const }) }));
  } finally {
    await endLive(ctx, p.orgId, live.id);
  }
}

/** Reads the live sources as the person, now, through one session at the gate. */
export async function readLive(ctx: AppContext, p: Principal, w: DayWindow, live: readonly DaySource[]): Promise<LiveRead[]> {
  return withTools(ctx, p, (tools) =>
    Promise.all(
      live.map(async (s): Promise<LiveRead> => {
        const r = await readSource(ctx, p, w, s, tools(s.name));
        return { source: s.name, activity: r.activity, ...(r.gap ? { gap: r.gap } : {}), ...(r.signIn ? { signIn: r.signIn } : {}), ...(r.lines ? { lines: r.lines } : {}) };
      }),
    ),
  );
}

/** Reads one live source again as the person and puts it in the hub's copy of the day, after an act of theirs changed what it says. */
export async function readAgain(ctx: AppContext, p: Principal, day: string, source: DaySource): Promise<void> {
  const copy = await copyOf(ctx.db, p, day);
  if (!copy) return;
  const [now] = source.own ? [{ source: source.name, ...(await readSource(ctx, p, windowOf(day), source, { reads: () => undefined })) }] : await readLive(ctx, p, windowOf(day), [source]);
  await keepCopy(ctx.db, p, day, copy.reads.map((r) => (r.source === source.name ? now! : r)), true);
}

/** The live sources' part of the day: the copy when it holds them all, else read now and kept for the person. */
async function liveDay(ctx: AppContext, p: Principal, w: DayWindow, live: readonly DaySource[]): Promise<readonly LiveRead[]> {
  const copy = await copyOf(ctx.db, p, w.day);
  const copied = copy && live.map((s) => copy.reads.find((r) => r.source === s.name));
  if (copied?.every((r) => r)) {
    for (const s of live) ctx.metrics.dayReads.add(1, { source: s.name, outcome: 'copy' });
    await wantCopy(ctx.db, p, w.day);
    return copied as LiveRead[];
  }
  const reads = await readLive(ctx, p, w, live);
  await keepCopy(ctx.db, p, w.day, reads, true);
  return reads;
}

/** The person's day, from every source, the live ones from the hub's copy. An admin viewing as them reads the same copy, audited in the admin's name, and writes nothing (VAN-2036). */
export async function readDay(ctx: AppContext, p: Principal, day: string = dayOf(), sources: readonly DaySource[] = SOURCES): Promise<DayRead> {
  const w = windowOf(day);
  await auditViewRead(ctx.db, p, 'day.read_as', w.day);
  const none: SourceTools = { reads: () => undefined };
  const mine = sources.filter((s) => !s.live);
  const live = sources.filter((s) => s.live);
  const [own, outside] = await Promise.all([Promise.all(mine.map((s) => readSource(ctx, p, w, s, none).then((r) => ({ source: s.name, ...r })))), live.length ? liveDay(ctx, p, w, live) : []]);
  const reads = [...own, ...outside];
  return {
    day: w.day,
    activity: reads.flatMap((r) => r.activity),
    gaps: reads.flatMap((r): DayGap[] => (r.gap ? [{ source: r.source, gap: r.gap, ...(r.signIn ? { signIn: r.signIn } : {}) }] : [])),
    lines: reads.flatMap((r) => r.lines ?? []),
    at: new Date().toISOString(),
  };
}

/** Whether the person's own tools read their mail and calendar now: from the hub's copy of today, or read once and kept when it has none. */
export async function readsMail(ctx: AppContext, p: Principal): Promise<boolean> {
  const live = await liveDay(ctx, p, windowOf(), SOURCES.filter((s) => s.live));
  return live.some((r) => r.source === microsoftSource.name && !r.gap);
}
